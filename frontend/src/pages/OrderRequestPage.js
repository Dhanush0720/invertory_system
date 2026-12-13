import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { messAPI, ordersAPI } from '../api';
import { useLang } from '../i18n';
import { Chip, SkeletonRows, EmptyState, fmtQty } from '../components/ui';
import VoiceEntry from '../components/VoiceEntry';
import { CATEGORY_EMOJI } from '../utils/foodPictures';

// Kitchen staff send tomorrow's shopping list from here instead of writing it on paper.
// It goes to the manager's Orders page for approval; nothing reaches the shop from this screen.

const CATS = ['DAIRY', 'VEGETABLE', 'GROCERY', 'FRUIT', 'MEAT', 'SPICE', 'OTHER'];
const CACHE = 'orderItems'; // last stock list, so the pictures still show without internet
const pad = (n) => String(n).padStart(2, '0');
const dayStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); return dayStr(d); };
const cached = () => { try { return JSON.parse(localStorage.getItem(CACHE)); } catch { return null; } };

export default function OrderRequestPage() {
  const { t, lang } = useLang();
  const [items, setItems] = useState(cached);
  const [orders, setOrders] = useState([]);
  const [cat, setCat] = useState('DAIRY');
  const neededFor = tomorrow();

  const load = useCallback(() => {
    messAPI.getItems().then((r) => {
      const slim = r.data.map(({ _id, name, nameTelugu, category, uom, quantity }) => ({ _id, name, nameTelugu, category, uom, quantity }));
      setItems(slim); localStorage.setItem(CACHE, JSON.stringify(slim));
    }).catch(() => setItems((x) => x || []));
    ordersAPI.list().then((r) => setOrders(r.data)).catch(() => {});
  }, []);
  useEffect(() => {
    load();
    const events = ['online', 'nirvahana:queue']; // back online, or a list kept on the phone has just gone out
    events.forEach((e) => window.addEventListener(e, load));
    return () => events.forEach((e) => window.removeEventListener(e, load));
  }, [load]);

  const requests = useMemo(() => orders.filter((o) => o.requestedBy && o.status !== 'cancelled'), [orders]);
  // "Same as last time": everything on the newest list sent for an earlier day, as the manager approved it
  const lastLines = useMemo(() => {
    const day = requests.filter((o) => o.neededFor < neededFor).map((o) => o.neededFor).sort().pop();
    const sum = new Map();
    for (const l of requests.filter((o) => o.neededFor === day).flatMap((o) => o.lines)) {
      const it = (items || []).find((i) => i._id === l.item);
      if (it) sum.set(it._id, { item: it._id, name: it.name, nameTelugu: it.nameTelugu, category: it.category, uom: it.uom, available: it.quantity, qtyUsed: (sum.get(it._id)?.qtyUsed || 0) + l.qty });
    }
    return [...sum.values()];
  }, [requests, items, neededFor]);
  const already = requests.filter((o) => o.neededFor === neededFor);

  if (!items) return <div className="page"><SkeletonRows /></div>;
  const cats = CATS.filter((c) => c === 'DAIRY' || items.some((i) => i.category === c));
  const shown = items.filter((i) => i.category === cat);
  const dayLabel = new Date(`${neededFor}T12:00:00`).toLocaleDateString(lang === 'te' ? 'te-IN' : 'en-IN', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <div className="page" style={{ maxWidth: 720 }}>
      <div className="page-header"><div><h1 className="page-title">{t('req.title')}</h1><p className="page-subtitle"><strong>{dayLabel}</strong> · {t('req.sub')}</p></div></div>
      <div className="qv-cats" role="tablist" aria-label={t('req.title')}>
        {cats.map((c) => (
          <button key={c} type="button" role="tab" aria-selected={cat === c} className={`qv-cat ${cat === c ? 'on' : ''}`} onClick={() => setCat(c)}>
            <span aria-hidden>{CATEGORY_EMOJI[c]}</span>{t(`cat.${c}`)}
          </button>
        ))}
      </div>
      {!shown.length && <EmptyState icon="box" title={t('req.empty')} />}
      <VoiceEntry kind="order" items={shown} lastLines={lastLines} neededFor={neededFor} onSaved={load} />
      {already.length > 0 && (
        <section style={{ marginTop: 28 }}>
          <h2 style={{ fontSize: 16, marginBottom: 10 }}>{t('req.yours')}</h2>
          {already.map((o) => (
            <div className="ui-row" key={o._id}>
              <div className="ui-row-main"><div className="ui-row-title">{o.lines.map((l) => `${l.name} ${fmtQty(l.qty)} ${t(`uom.${l.uom}`, l.uom)}`).join(', ')}</div></div>
              <Chip tone={o.status === 'pending_approval' ? 'warn' : 'ok'}>{t(`orders.status.${o.status}`)}</Chip>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
