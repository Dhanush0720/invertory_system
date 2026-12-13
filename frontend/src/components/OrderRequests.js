import React, { useEffect, useState } from 'react';
import { masterAPI, ordersAPI } from '../api';
import { useLang } from '../i18n';
import { Icon, Card, Chip, useToast, errMsg } from './ui';

// The manager's check: each list from kitchen staff, editable, sent to the shop with one tap.
const waNumber = (p) => { const d = String(p || '').replace(/\D/g, ''); return d.length === 10 ? `91${d}` : d; };

function RequestCard({ order, vendors, onDone }) {
  const { t, lang } = useLang();
  const toast = useToast();
  const [qty, setQty] = useState(() => Object.fromEntries(order.lines.map((l) => [l.item, String(l.qty)])));
  const [vendorId, setVendorId] = useState(order.vendor?._id || '');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false); // WhatsApp gateway did not answer: offer the manager's own WhatsApp
  const [opened, setOpened] = useState(false);

  const kept = order.lines.filter((l) => Number(qty[l.item]) > 0);
  const vendor = vendors.find((v) => v._id === vendorId) || (order.vendor?._id === vendorId ? order.vendor : null);
  const dirty = vendorId !== (order.vendor?._id || '') || order.lines.some((l) => Number(qty[l.item]) !== l.qty);

  const run = async (fn) => {
    setBusy(true);
    try { await fn(); } catch (e) {
      if (e.response?.status === 502) setFailed(true);
      toast(errMsg(e), 'bad');
      await onDone(); // quantities may have been saved even though sending failed
    } finally { setBusy(false); }
  };
  const approve = () => run(async () => {
    if (dirty) await ordersAPI.update(order._id, { vendorId, lines: kept.map((l) => ({ item: l.item, qty: Number(qty[l.item]) })) });
    await ordersAPI.approve(order._id);
    toast(t('orders.status.sent')); await onDone();
  });
  const markSent = () => run(async () => { await ordersAPI.approve(order._id, true); toast(t('orders.status.sent')); await onDone(); });
  const cancel = () => window.confirm(`${t('orders.cancel')}?`) && run(async () => { await ordersAPI.cancel(order._id); await onDone(); });

  const day = new Date(`${order.neededFor}T12:00:00`).toLocaleDateString(lang === 'te' ? 'te-IN' : 'en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  return (
    <Card title={order.vendor?.name || t('orders.noVendor')} action={<Chip tone="warn">{t('req.for')} {day}</Chip>}>
      <div className="ui-row-sub" style={{ marginBottom: 6 }}>{order.requestedBy} · {order.code}</div>
      {order.lines.map((l) => (
        <label className="ui-row" key={l.item}>
          <span className="ui-row-main ui-row-title" style={Number(qty[l.item]) > 0 ? undefined : { textDecoration: 'line-through', opacity: .55 }}>{l.name}</span>
          <input type="number" inputMode="decimal" min="0" step="any" className="ui-input" style={{ width: 92, textAlign: 'right' }} value={qty[l.item] ?? ''} onChange={(e) => setQty({ ...qty, [l.item]: e.target.value })} />
          <span style={{ minWidth: 44 }}>{t(`uom.${l.uom}`, l.uom)}</span>
        </label>
      ))}
      {(!order.vendor || !vendor?.phone) && (
        <select className="ui-input" style={{ marginTop: 10, width: '100%' }} value={vendorId} onChange={(e) => setVendorId(e.target.value)} aria-label={t('req.chooseShop')}>
          <option value="">{t('req.chooseShop')}</option>{vendors.map((v) => <option key={v._id} value={v._id}>{v.name}</option>)}
        </select>
      )}
      {vendor && !vendor.phone && <div className="ui-row-sub" style={{ marginTop: 6, color: 'var(--danger)' }}>{t('req.noPhone')}</div>}
      <div className="ui-actions req-actions">
        <button className="ui-btn ui-btn-primary" disabled={busy || !vendor?.phone || !kept.length} onClick={approve}><Icon name="send" size={15} />{t('orders.approveSend')}</button>
        <button className="ui-btn ui-btn-danger" disabled={busy} onClick={cancel}>{t('common.cancel')}</button>
      </div>
      {failed && !dirty && vendor?.phone && (
        <div className="ui-actions req-actions">
          <a className="ui-btn" target="_blank" rel="noopener noreferrer" href={`https://wa.me/${waNumber(vendor.phone)}?text=${encodeURIComponent(order.message || '')}`} onClick={() => setOpened(true)}><Icon name="chat" size={15} />{t('req.manual')}</a>
          {opened && <button className="ui-btn ui-btn-primary" disabled={busy} onClick={markSent}><Icon name="check" size={15} />{t('req.markSent')}</button>}
        </div>
      )}
    </Card>
  );
}

export default function OrderRequests({ orders, onDone }) {
  const { t } = useLang();
  const [vendors, setVendors] = useState([]);
  const list = orders.filter((o) => o.requestedBy && o.status === 'pending_approval');
  const any = list.length > 0;
  useEffect(() => { if (any) masterAPI.getAll('vendors').then((r) => setVendors(r.data)).catch(() => {}); }, [any]);
  if (!any) return null;
  return (
    <section style={{ marginBottom: 24 }}>
      <h2 style={{ fontSize: 17, marginBottom: 10 }}>{t('req.fromStaff')} ({list.length})</h2>
      <div className="ui-grid">{list.map((o) => <RequestCard key={o._id} order={o} vendors={vendors} onDone={onDone} />)}</div>
    </section>
  );
}
