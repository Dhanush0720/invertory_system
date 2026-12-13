import React, { useCallback, useEffect, useState } from 'react';
import { ordersAPI } from '../api';
import { useAuth } from '../context/AuthContext';
import { useLang } from '../i18n';
import OrderRequests from '../components/OrderRequests';
import { Icon, Chip, Card, Segmented, EmptyState, SkeletonRows, Modal, useToast, errMsg, fmtQty, timeAgo } from '../components/ui';

const FLOW = ['pending_approval', 'sent', 'confirmed', 'received'];
const TONE = { pending_approval: 'warn', sent: 'info', confirmed: 'info', received: 'ok', cancelled: 'muted' };

function Pipeline({ status }) {
  if (status === 'cancelled') return null;
  const idx = FLOW.indexOf(status);
  return (
    <div className="ui-steps" aria-hidden="true">
      {FLOW.map((s, i) => (
        <React.Fragment key={s}>
          {i > 0 && <span className={`ui-step-line ${i <= idx ? 'done' : ''}`} />}
          <span className={`ui-step ${i < idx ? 'done' : i === idx ? 'now' : ''}`} />
        </React.Fragment>
      ))}
    </div>
  );
}

export default function OrdersPage() {
  const { t } = useLang();
  const toast = useToast();
  const { user } = useAuth();
  const canManage = ['admin', 'mess'].includes(user?.role);
  const [tab, setTab] = useState('suggested');
  const [days, setDays] = useState(1);
  const [sug, setSug] = useState(null);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [receiving, setReceiving] = useState(null);

  const load = useCallback(async () => {
    try {
      const [o, s] = await Promise.all([ordersAPI.list(), canManage ? ordersAPI.suggest(days) : Promise.resolve({ data: null })]);
      setOrders(o.data); setSug(s.data);
    } catch (e) { toast(errMsg(e), 'bad'); } finally { setLoading(false); }
  }, [days, canManage, toast]);
  useEffect(() => { load(); }, [load]);

  const run = async (key, fn, okMsg) => {
    setBusy(key);
    try { await fn(); if (okMsg) toast(okMsg); await load(); } catch (e) { toast(errMsg(e), 'bad'); } finally { setBusy(''); }
  };
  const createFor = (sup) => run(`c${sup.vendor.id}`, async () => {
    await ordersAPI.create({ vendorId: sup.vendor.id, lines: sup.lines.map((l) => ({ item: l.item, qty: l.qty })) });
    setTab('all');
  }, t('orders.create'));

  const headcount = sug ? Object.entries(sug.headcount || {}).map(([m, n]) => `${t(`meal.${m.toUpperCase()}`)} ${n}`).join(' · ') : '';
  const waiting = orders.filter((o) => o.status === 'pending_approval').length;

  return (
    <div className="page">
      <div className="page-header"><h1 className="page-title">{t('orders.title')}</h1><p className="page-subtitle">{t('orders.sub')}</p></div>
      {canManage && <OrderRequests orders={orders} onDone={load} />}
      <div style={{ marginBottom: 16, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <Segmented value={tab} onChange={setTab} options={[
          ...(canManage ? [{ value: 'suggested', label: t('orders.tab.suggested'), icon: 'bolt' }] : []),
          { value: 'all', label: t('orders.tab.all'), icon: 'cart', badge: waiting || null }
        ]} />
        {tab === 'suggested' && canManage && <Segmented value={days} onChange={setDays} options={[{ value: 1, label: t('orders.today') }, { value: 3, label: t('orders.3days') }, { value: 7, label: t('orders.week') }]} />}
      </div>

      {loading ? <SkeletonRows /> : tab === 'suggested' && canManage && sug && (
        <div className="ui-grid">
          {headcount && <div className="ui-row-sub">{t('orders.headcount')}: {headcount}</div>}
          {!sug.suppliers.length && !sug.noVendor.length && <Card><EmptyState icon="check" title={t('orders.noShortage')} /></Card>}
          {sug.suppliers.map((s) => (
            <Card key={s.vendor.id} title={s.vendor.name} action={
              <div className="ui-actions">
                {!s.vendor.phone && <Chip tone="warn">No WhatsApp number</Chip>}
                <button className="ui-btn ui-btn-primary ui-btn-sm" disabled={busy === `c${s.vendor.id}`} onClick={() => createFor(s)}>{t('orders.create')}</button>
              </div>}>
              {s.lines.map((l) => (
                <div className="ui-row" key={l.item}><div className="ui-row-main ui-row-title">{l.name}</div><strong>{fmtQty(l.qty)} {l.uom}</strong>{l.estimatedCost != null && <span className="ui-row-sub" style={{ minWidth: 70, textAlign: 'right' }}>≈ ₹{Math.round(l.estimatedCost)}</span>}</div>
              ))}
            </Card>
          ))}
          {sug.noVendor.length > 0 && (
            <div className="ui-banner warn"><Icon name="alert" size={18} /><div><strong>{t('orders.noVendor')}:</strong> {sug.noVendor.map((x) => `${x.name} (${fmtQty(x.shortage)} ${x.uom})`).join(', ')}.<div className="ui-row-sub">Set a supplier on these items in Mess &gt; Stock Catalog.</div></div></div>
          )}
          {sug.unmatched.length > 0 && (
            <div className="ui-banner warn"><Icon name="alert" size={18} /><div><strong>{t('orders.unmatched')}:</strong>
              <ul style={{ margin: '6px 0 0 18px' }}>{sug.unmatched.map((u) => <li key={u.name}>{u.name} <span className="ui-row-sub">({u.reason})</span></li>)}</ul>
              <div className="ui-row-sub">Add the item to the Stock Catalog (or add the menu spelling under "Other names") so it is counted.</div></div></div>
          )}
          {sug.warnings.map((w) => <div key={w.name} className="ui-banner warn"><Icon name="alert" size={18} /><div>{w.warning}</div></div>)}
        </div>
      )}

      {!loading && tab === 'all' && (
        <Card pad={false}>
          {!orders.length ? <EmptyState icon="cart" title={t('common.none')} hint="Orders you create from suggestions appear here with their status." /> : (
            <div className="ui-table-wrap"><table className="ui-table">
              <thead><tr><th>Order</th><th>Items</th><th>{t('common.status')}</th><th>{t('common.actions')}</th></tr></thead>
              <tbody>{orders.map((o) => (
                <tr key={o._id}>
                  <td><strong>{o.code}</strong><div className="ui-row-sub">{o.vendor?.name || '—'} · {timeAgo(o.createdAt)}{o.neededFor ? ` · ${t('req.for')} ${o.neededFor.split('-').reverse().join('-')}` : ''}</div></td>
                  <td style={{ maxWidth: 320 }}>{o.lines.slice(0, 3).map((l) => `${l.name} ${fmtQty(l.qty)}${l.uom}`).join(', ')}{o.lines.length > 3 && ` +${o.lines.length - 3}`}</td>
                  <td><div style={{ display: 'grid', gap: 6 }}><Chip tone={TONE[o.status]}>{t(`orders.status.${o.status}`)}</Chip><Pipeline status={o.status} /></div></td>
                  <td><div className="ui-actions">
                    {canManage && o.status === 'pending_approval' && <button className="ui-btn ui-btn-primary ui-btn-sm" disabled={busy === o._id} onClick={() => run(o._id, () => ordersAPI.approve(o._id), 'Sent')}><Icon name="send" size={13} />{t('orders.approveSend')}</button>}
                    {canManage && o.status === 'sent' && <button className="ui-btn ui-btn-sm" onClick={() => run(o._id, () => ordersAPI.confirm(o._id))}>{t('orders.markConfirmed')}</button>}
                    {['sent', 'confirmed'].includes(o.status) && <button className="ui-btn ui-btn-sm" onClick={() => setReceiving({ order: o, qty: Object.fromEntries(o.lines.map((l) => [l.item, String(Math.max(0, l.qty - (l.qtyReceived || 0)))])) })}>{t('orders.receive')}</button>}
                    {canManage && ['pending_approval', 'sent', 'confirmed'].includes(o.status) && <button className="ui-btn ui-btn-sm ui-btn-danger" onClick={() => window.confirm(`${t('orders.cancel')}?`) && run(o._id, () => ordersAPI.cancel(o._id))}>{t('common.cancel')}</button>}
                  </div></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </Card>
      )}

      {receiving && (
        <Modal title={`${t('orders.receive')}: ${receiving.order.code}`} onClose={() => setReceiving(null)}
          footer={<><button className="ui-btn" onClick={() => setReceiving(null)}>{t('common.cancel')}</button>
            <button className="ui-btn ui-btn-primary" onClick={() => run('recv', async () => {
              await ordersAPI.receive(receiving.order._id, receiving.order.lines.map((l) => ({ item: l.item, qtyReceived: Number(receiving.qty[l.item]) || 0 })));
              setReceiving(null);
            }, 'Stock updated')}>{t('common.save')}</button></>}>
          <p className="ui-row-sub" style={{ marginBottom: 12 }}>Enter what actually arrived. Stock and purchase records are updated.</p>
          {receiving.order.lines.map((l) => (
            <div className="ui-row" key={l.item}>
              <div className="ui-row-main"><div className="ui-row-title">{l.name}</div><div className="ui-row-sub">Ordered {fmtQty(l.qty)} {l.uom}{l.qtyReceived ? ` · already received ${fmtQty(l.qtyReceived)}` : ''}</div></div>
              <input type="number" min="0" step="any" className="ui-input" style={{ width: 110 }} value={receiving.qty[l.item]} onChange={(e) => setReceiving({ ...receiving, qty: { ...receiving.qty, [l.item]: e.target.value } })} />
            </div>
          ))}
        </Modal>
      )}
    </div>
  );
}
