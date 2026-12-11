import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { opsAPI, staffAPI } from '../api';
import { useAuth } from '../context/AuthContext';
import { useLang } from '../i18n';
import { Icon, Chip, Card, Kpi, EmptyState, SkeletonRows, useToast, errMsg, fmtQty, fmtTimeIST, timeAgo } from '../components/ui';

export const STATUS_TONE = { present: 'ok', late: 'warn', absent: 'bad', leave: 'info', off: 'muted', pending: 'muted' };
const initials = (n = '') => n.split(' ').map((x) => x[0]).join('').slice(0, 2).toUpperCase();

export default function TodayPage() {
  const { t } = useLang();
  const toast = useToast();
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [roster, setRoster] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const canManage = ['admin', 'staff', 'mess'].includes(user?.role);

  const load = useCallback(async () => {
    try {
      const { data: d } = await opsAPI.today();
      setData(d);
      const r = await staffAPI.attendance(d.date);
      setRoster(r.data.roster || []);
    } catch (e) { toast(errMsg(e), 'bad'); } finally { setLoading(false); }
  }, [toast]);

  useEffect(() => { load(); const id = setInterval(load, 60000); return () => clearInterval(id); }, [load]);

  const decide = async (id, decision) => {
    try { await staffAPI.decide(id, decision); toast(decision === 'approved' ? 'Approved' : 'Rejected'); load(); } catch (e) { toast(errMsg(e), 'bad'); }
  };
  const sendDigest = async () => {
    setBusy(true);
    try { await opsAPI.sendDigest(); toast(t('today.digestSent')); } catch (e) { toast(errMsg(e), 'bad'); } finally { setBusy(false); }
  };

  if (loading) return <div className="page"><SkeletonRows n={5} /></div>;
  if (!data) return <div className="page"><EmptyState icon="alert" title="Could not load" action={<button className="ui-btn" onClick={load}>{t('common.refresh')}</button>} /></div>;

  const onDuty = roster.filter((r) => !['off', 'leave'].includes(r.status));
  const checkedIn = onDuty.filter((r) => ['present', 'late'].includes(r.status)).length;
  const attentionCount = data.alerts.length + data.pendingLeaves.length + data.orders.pendingApproval.length;
  const dateLabel = new Date(`${data.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <div className="page">
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h1 className="page-title">{t('today.title')}</h1>
          <p className="page-subtitle">{dateLabel} · {t('today.sub')}</p>
        </div>
        {['admin', 'mess'].includes(user?.role) && (
          <button className="ui-btn" onClick={sendDigest} disabled={busy}><Icon name="send" size={15} />{t('today.sendDigest')}</button>
        )}
      </div>

      <div className="ui-grid ui-grid-kpi" style={{ marginBottom: 16 }}>
        <Kpi icon="users" tone="ok" label={t('today.kpi.checkedIn')} value={`${checkedIn}/${onDuty.length}`} />
        <Kpi icon="alert" tone={attentionCount ? 'bad' : 'ok'} label={t('today.kpi.attention')} value={attentionCount} />
        <Kpi icon="cart" tone={data.orders.pendingApproval.length ? 'warn' : 'info'} label={t('today.kpi.orders')} value={data.orders.pendingApproval.length} />
        <Kpi icon="inbox" tone={data.inbox.length ? 'warn' : 'info'} label={t('today.kpi.inbox')} value={data.inbox.length} />
      </div>

      <div className="ui-grid ui-grid-2">
        <Card title={t('today.attention')}>
          {!attentionCount ? <EmptyState icon="check" title={t('today.allGood')} /> : (
            <div>
              {data.pendingLeaves.map((l) => (
                <div className="ui-row" key={l.id}>
                  <div className="ui-avatar"><Icon name="calendar" size={15} /></div>
                  <div className="ui-row-main">
                    <div className="ui-row-title">{l.name}: {t('nav.staff')} / {t('staff.tab.leave')}</div>
                    <div className="ui-row-sub">{l.from}{l.to !== l.from ? ` → ${l.to}` : ''} · {l.reason}</div>
                  </div>
                  {canManage && <div className="ui-actions">
                    <button className="ui-btn ui-btn-sm ui-btn-primary" onClick={() => decide(l.id, 'approved')}>{t('common.approve')}</button>
                    <button className="ui-btn ui-btn-sm" onClick={() => decide(l.id, 'rejected')}>{t('common.reject')}</button>
                  </div>}
                </div>
              ))}
              {data.orders.pendingApproval.length > 0 && (
                <div className="ui-row">
                  <div className="ui-avatar"><Icon name="cart" size={15} /></div>
                  <div className="ui-row-main">
                    <div className="ui-row-title">{data.orders.pendingApproval.length} {t('orders.status.pending_approval')}</div>
                    <div className="ui-row-sub">{data.orders.pendingApproval.map((o) => `${o.code} (${o.vendor || '?'})`).join(', ')}</div>
                  </div>
                  <Link className="ui-btn ui-btn-sm ui-btn-primary" to="/orders">{t('nav.orders')}</Link>
                </div>
              )}
              {data.alerts.map((a) => (
                <div className="ui-row" key={a._id}>
                  <div className="ui-avatar" style={{ color: a.severity === 'High' ? 'var(--danger)' : 'var(--warning)' }}><Icon name={a.source === 'staff' ? 'users' : 'box'} size={15} /></div>
                  <div className="ui-row-main"><div className="ui-row-title">{a.message}</div><div className="ui-row-sub">{a.recommended_action} · {timeAgo(a.createdAt)}</div></div>
                  <Chip tone={a.severity === 'High' ? 'bad' : 'warn'}>{a.issue_type}</Chip>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title={t('today.staff')} action={canManage && <Link to="/staff" className="ui-btn ui-btn-sm ui-btn-ghost">{t('nav.staff')} <Icon name="chevR" size={14} /></Link>}>
          {!roster.length ? <EmptyState icon="users" title={t('staff.noStaff')} action={canManage && <Link className="ui-btn ui-btn-primary" to="/staff">{t('staff.add')}</Link>} /> : roster.map((r) => (
            <div className="ui-row" key={r.staff._id}>
              <div className="ui-avatar">{initials(r.staff.name)}</div>
              <div className="ui-row-main"><div className="ui-row-title">{r.staff.name}</div><div className="ui-row-sub">{r.staff.role.replace(/_/g, ' ')} · {r.staff.shiftStart}–{r.staff.shiftEnd}</div></div>
              <div style={{ textAlign: 'right' }}>
                <Chip tone={STATUS_TONE[r.status]} dot>{t(`status.${r.status}`)}</Chip>
                {r.checkInAt && <div className="ui-row-sub">{fmtTimeIST(r.checkInAt)}</div>}
              </div>
            </div>
          ))}
        </Card>

        <Card title={t('today.usage')}>
          {!data.usageYesterday.length ? <EmptyState icon="utensils" title={t('today.noUsage')} /> : data.usageYesterday.map((u) => (
            <div className="ui-row" key={u.name}><div className="ui-row-main ui-row-title">{u.name}</div><strong>{fmtQty(u.qty)} <span style={{ color: 'var(--text3)', fontWeight: 500 }}>{u.uom}</span></strong></div>
          ))}
        </Card>

        <Card title={t('today.messages')} action={<Link to="/inbox" className="ui-btn ui-btn-sm ui-btn-ghost">{t('nav.inbox')} <Icon name="chevR" size={14} /></Link>}>
          {!data.inbox.length ? <EmptyState icon="inbox" title={t('inbox.empty')} /> : data.inbox.slice(0, 5).map((m) => (
            <div className="ui-row" key={m.id}>
              <div className="ui-row-main"><div className="ui-row-title">{m.from}{m.urgent && <> <Chip tone="bad">{t('inbox.urgent')}</Chip></>}</div><div className="ui-row-sub" style={{ whiteSpace: 'normal' }}>{m.body.slice(0, 120)}</div></div>
              <span className="ui-row-sub">{timeAgo(m.at)}</span>
            </div>
          ))}
        </Card>
      </div>

      {user?.role === 'admin' && (!data.whatsapp.configured || !data.whatsapp.managerSet) && (
        <div style={{ marginTop: 24, padding: '10px 14px', borderRadius: 8, background: 'var(--card-bg, rgba(255,255,255,0.03))', border: '1px solid var(--border)', display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text3)' }}>
          <span style={{ color: '#eab308', display: 'flex', alignItems: 'center' }} title="Troubleshoot notice">
            <Icon name="alert" size={15} />
          </span>
          <span>
            {!data.whatsapp.configured ? t('today.waSetup') : t('today.waManager')}
            {data.whatsapp.openwaProblem && <span style={{ display: 'block', marginTop: 2 }}>OpenWA: {data.whatsapp.openwaProblem}</span>}
          </span>
        </div>
      )}
    </div>
  );
}
