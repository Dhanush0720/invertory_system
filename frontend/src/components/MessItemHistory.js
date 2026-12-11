import React, { useEffect, useState } from 'react';
import { messAPI } from '../api';
import { Modal, Icon, Chip, SkeletonRows, errMsg, fmtQty } from './ui';

const monthName = (m) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
const dateName = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const KIND = { bought: { tone: 'ok', label: 'Bought', sign: '+' }, used: { tone: 'info', label: 'Used', sign: '−' }, spoiled: { tone: 'bad', label: 'Spoiled', sign: '−' } };

// One mess item's story: what is in stock now, and month by month how much was bought, used and spoiled.
export default function MessItemHistory({ itemId, onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    messAPI.getItemHistory(itemId).then((r) => alive && setData(r.data)).catch((e) => alive && setError(errMsg(e)));
    return () => { alive = false; };
  }, [itemId]);

  const item = data?.item;
  const uom = item?.uom || '';
  const months = data?.months || [];
  const total = months.reduce((a, m) => ({ bought: a.bought + m.bought, used: a.used + m.used, spoiled: a.spoiled + m.spoiled, spent: a.spent + m.spent }), { bought: 0, used: 0, spoiled: 0, spent: 0 });
  const low = item && item.quantity <= item.threshold;

  return (
    <Modal title={item ? item.name : 'Item details'} onClose={onClose} width={640}>
      {error ? <div className="ui-banner bad"><Icon name="alert" size={16} /><div>{error}</div></div>
        : !data ? <SkeletonRows />
        : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {item.nameTelugu && <div style={{ marginTop: -6, color: 'var(--text3)', fontSize: 13 }}>{item.nameTelugu}</div>}

            <div className="mih-stats">
              <div><span>In stock now</span><b style={{ color: item.quantity <= 0 ? 'var(--danger)' : low ? 'var(--warning)' : 'var(--text)' }}>{fmtQty(item.quantity)} {uom}</b></div>
              <div><span>Reorder below</span><b>{fmtQty(item.threshold)} {uom}</b></div>
              <div><span>Cost per {uom || 'unit'}</span><b>₹{Number(item.costPerUnit || 0).toLocaleString('en-IN')}</b></div>
              <div><span>Stock value</span><b>₹{Math.round((item.quantity || 0) * (item.costPerUnit || 0)).toLocaleString('en-IN')}</b></div>
            </div>

            <div>
              <h4 className="mih-h">Month by month <small>last 12 months</small></h4>
              {!months.length ? <p className="mih-empty">Nothing bought or used for this item in the last 12 months.</p> : (
                <div className="mih-table-wrap">
                  <table className="mih-table">
                    <thead><tr><th>Month</th><th>Bought</th><th>Used</th><th>Spoiled</th><th>Spent</th></tr></thead>
                    <tbody>
                      {months.map((m) => (
                        <tr key={m.month}>
                          <td>{monthName(m.month)}</td>
                          <td className="pos">{m.bought ? `${fmtQty(m.bought)} ${uom}` : '—'}</td>
                          <td>{m.used ? `${fmtQty(m.used)} ${uom}` : '—'}</td>
                          <td className={m.spoiled ? 'neg' : ''}>{m.spoiled ? `${fmtQty(m.spoiled)} ${uom}` : '—'}</td>
                          <td>{m.spent ? `₹${Math.round(m.spent).toLocaleString('en-IN')}` : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                    {months.length > 1 && (
                      <tfoot><tr><td>Total</td><td className="pos">{fmtQty(total.bought)} {uom}</td><td>{fmtQty(total.used)} {uom}</td><td className={total.spoiled ? 'neg' : ''}>{fmtQty(total.spoiled)} {uom}</td><td>₹{Math.round(total.spent).toLocaleString('en-IN')}</td></tr></tfoot>
                    )}
                  </table>
                </div>
              )}
            </div>

            <div>
              <h4 className="mih-h">Recent entries</h4>
              {!data.recent.length ? <p className="mih-empty">No entries yet.</p> : (
                <div>{data.recent.map((r, i) => (
                  <div className="ui-row" key={i} style={{ padding: '8px 0' }}>
                    <div className="ui-row-main">
                      <div className="ui-row-title"><Chip tone={KIND[r.kind].tone}>{KIND[r.kind].label}</Chip> <b>{KIND[r.kind].sign}{fmtQty(r.qty)} {uom}</b></div>
                      {r.note && <div className="ui-row-sub">{r.note}</div>}
                    </div>
                    <div className="ui-row-sub" style={{ whiteSpace: 'nowrap' }}>{dateName(r.date)}</div>
                  </div>
                ))}</div>
              )}
            </div>
          </div>
        )}
    </Modal>
  );
}
