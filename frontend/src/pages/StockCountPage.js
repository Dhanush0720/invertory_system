import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { messAPI } from '../api';
import { useLang } from '../i18n';
import { Icon, Card, EmptyState, SkeletonRows, useToast, errMsg, fmtQty } from '../components/ui';

export default function StockCountPage() {
  const { t } = useLang();
  const toast = useToast();
  const [items, setItems] = useState([]);
  const [counts, setCounts] = useState({});
  const [reason, setReason] = useState('');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try { setItems((await messAPI.getItems()).data); setCounts({}); } catch (e) { toast(errMsg(e), 'bad'); } finally { setLoading(false); }
  }, [toast]);
  useEffect(() => { load(); }, [load]);

  const changed = useMemo(() => items.filter((i) => counts[i._id] !== undefined && counts[i._id] !== '' && Number(counts[i._id]) !== i.quantity), [items, counts]);
  const shown = items.filter((i) => i.name.toLowerCase().includes(q.toLowerCase()) || (i.nameTelugu || '').includes(q));

  const save = async () => {
    if (!changed.length) return toast(t('count.nothing'), 'bad');
    setSaving(true);
    let ok = 0;
    try {
      for (const i of changed) { await messAPI.countItem(i._id, { countedQty: Number(counts[i._id]), reason: reason.trim() || 'Physical count' }); ok++; }
      toast(`${t('count.saved')} (${ok})`);
    } catch (e) { toast(`${errMsg(e)} (${ok}/${changed.length})`, 'bad'); } finally { setSaving(false); load(); }
  };

  return (
    <div className="page">
      <div className="page-header"><h1 className="page-title">{t('count.title')}</h1><p className="page-subtitle">{t('count.sub')}</p></div>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
        <input className="ui-input" style={{ maxWidth: 260 }} placeholder={t('common.search')} value={q} onChange={(e) => setQ(e.target.value)} />
        <input className="ui-input" style={{ maxWidth: 320 }} placeholder={t('count.reason')} value={reason} onChange={(e) => setReason(e.target.value)} />
        <button className="ui-btn ui-btn-primary" onClick={save} disabled={saving || !changed.length}><Icon name="check" size={15} />{t('count.save')}{changed.length ? ` (${changed.length})` : ''}</button>
      </div>
      {loading ? <SkeletonRows n={6} /> : (
        <Card pad={false}>
          {!shown.length ? <EmptyState icon="box" title={t('common.none')} /> : (
            <div className="ui-table-wrap"><table className="ui-table">
              <thead><tr><th>{t('common.name')}</th><th className="ui-num">{t('count.expected')}</th><th style={{ width: 140 }}>{t('count.counted')}</th><th className="ui-num">{t('count.diff')}</th></tr></thead>
              <tbody>{shown.map((i) => {
                const v = counts[i._id]; const has = v !== undefined && v !== '';
                const d = has ? Math.round((Number(v) - i.quantity) * 1000) / 1000 : null;
                return (
                  <tr key={i._id}>
                    <td><strong>{i.name}</strong>{i.nameTelugu && <div className="ui-row-sub">{i.nameTelugu}</div>}</td>
                    <td className="ui-num">{fmtQty(i.quantity)} {i.uom}</td>
                    <td><input type="number" inputMode="decimal" min="0" step="any" className="ui-input" value={v ?? ''} onChange={(e) => setCounts({ ...counts, [i._id]: e.target.value })} /></td>
                    <td className="ui-num" style={{ fontWeight: 700, color: d === null || d === 0 ? 'var(--text3)' : d < 0 ? 'var(--danger)' : 'var(--success)' }}>{d === null ? '—' : d > 0 ? `+${d}` : d}</td>
                  </tr>
                );
              })}</tbody>
            </table></div>
          )}
        </Card>
      )}
    </div>
  );
}
