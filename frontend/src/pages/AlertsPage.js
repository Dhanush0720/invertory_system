import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { alertsAPI, itemsAPI } from '../api';
import { useAuth } from '../context/AuthContext';
import { Icon, Chip, Card, EmptyState, SkeletonRows, useToast, errMsg, timeAgo } from '../components/ui';
import { isInventoryAlert, alertItemId } from '../utils/alerts';

const KIND = {
  'Anomaly Detection': { icon: 'search', label: 'Unusual activity' },
  'Stockout Alert': { icon: 'box', label: 'Running out' },
  'Stockout Risk': { icon: 'box', label: 'Running out' }
};

export default function AlertsPage() {
  const { can } = useAuth();
  const toast = useToast();
  const [alerts, setAlerts] = useState([]);
  const [names, setNames] = useState({}); // item id -> item name, for alerts that only carry the id
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(null);

  const load = useCallback(async () => {
    try {
      const list = (await alertsAPI.getActive()).data.filter(isInventoryAlert);
      list.sort((a, b) => (a.severity === 'High' ? 0 : 1) - (b.severity === 'High' ? 0 : 1));
      setAlerts(list);
      const missing = [...new Set(list.filter((a) => !a.item?.itemName).map(alertItemId).filter(Boolean))];
      const found = await Promise.all(missing.map((id) => itemsAPI.getOne(id).then((r) => [id, r.data?.itemName]).catch(() => [id, null])));
      setNames(Object.fromEntries(found.filter(([, n]) => n)));
    } catch (e) { toast(errMsg(e), 'bad'); } finally { setLoading(false); }
  }, [toast]);
  useEffect(() => { load(); }, [load]);

  const resolve = async (a) => {
    setBusy(a._id);
    try { await alertsAPI.resolve(a._id); toast('Marked as done'); setAlerts((x) => x.filter((y) => y._id !== a._id)); window.dispatchEvent(new Event('nirvahana:alerts-changed')); }
    catch (e) { toast(errMsg(e), 'bad'); } finally { setBusy(null); }
  };

  const high = alerts.filter((a) => a.severity === 'High').length;

  return (
    <div className="page">
      <div className="page-header">
        <h1 className="page-title"><Icon name="bell" size={24} style={{ verticalAlign: '-3px', marginRight: 10, color: 'var(--accent)' }} />Alerts</h1>
        <p className="page-subtitle">
          {loading ? 'Checking stock and recent activity…'
            : alerts.length ? `${alerts.length} to look at${high ? `, ${high} urgent` : ''}. Tap an item to open it.`
            : 'Stock levels and distributions look normal.'}
        </p>
      </div>
      {loading ? <SkeletonRows /> : (
        <Card pad={false}>
          {!alerts.length ? <EmptyState icon="check" title="No alerts right now" /> : (
            <div style={{ padding: '4px 18px' }}>{alerts.map((a) => {
              const id = alertItemId(a);
              const name = a.item?.itemName || names[id];
              const kind = KIND[a.issue_type] || { icon: 'alert', label: a.issue_type };
              return (
                <div className="ui-row alert-row" key={a._id} style={{ alignItems: 'flex-start' }}>
                  <div className="ui-avatar" style={{ color: a.severity === 'High' ? 'var(--danger)' : 'var(--warning)' }}><Icon name={kind.icon} size={15} /></div>
                  <div className="ui-row-main">
                    <div className="ui-row-title">
                      {id && name ? <Link to={`/inventory?item=${encodeURIComponent(id)}`} className="alert-item-link">{name}</Link> : kind.label}
                      {' '}<Chip tone={a.severity === 'High' ? 'bad' : 'warn'}>{a.severity === 'High' ? 'Urgent' : 'Check soon'}</Chip>
                      {' '}<Chip tone="muted">{kind.label}</Chip>
                    </div>
                    <div style={{ fontSize: 13.5, marginTop: 4, color: 'var(--text2)' }}>{a.message}</div>
                    {a.recommended_action && <div style={{ fontSize: 13, marginTop: 6, color: 'var(--text)' }}><b>Suggested:</b> {a.recommended_action}</div>}
                    {a.createdAt && <div className="ui-row-sub">{timeAgo(a.createdAt)}</div>}
                  </div>
                  <div className="ui-actions alert-actions" style={{ flexShrink: 0 }}>
                    {id && <Link className="ui-btn ui-btn-sm" to={`/inventory?item=${encodeURIComponent(id)}`}><Icon name="arrowR" size={14} />Open item</Link>}
                    {can('edit') && <button className="ui-btn ui-btn-sm ui-btn-primary" disabled={busy === a._id} onClick={() => resolve(a)}><Icon name="check" size={14} />Done</button>}
                  </div>
                </div>
              );
            })}</div>
          )}
        </Card>
      )}
    </div>
  );
}
