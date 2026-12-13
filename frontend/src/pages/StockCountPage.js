import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { messAPI } from '../api';
import { useLang } from '../i18n';
import { useAuth } from '../context/AuthContext';
import { useIsPhone } from '../hooks/useIsPhone';
import { useSpeaker } from '../hooks/useSpeaker';
import { CATEGORY_EMOJI, pictureOf } from '../utils/foodPictures';
import { Icon, Card, EmptyState, SkeletonRows, useToast, errMsg, fmtQty } from '../components/ui';

const diffOf = (v, i) => (v !== undefined && v !== '' ? Math.round((Number(v) - i.quantity) * 1000) / 1000 : null);
const signed = (d) => (d > 0 ? `+${d}` : `${d}`);

// One item as a picture card: tap the picture to hear the name, type the count in the big box.
function CountCard({ item, value, onChange, say }) {
  const { t, lang } = useLang();
  const name = (lang === 'te' && item.nameTelugu) || item.name;
  const other = name === item.name ? item.nameTelugu : item.name;
  const unit = t(`uom.${item.uom}`, item.uom);
  const d = diffOf(value, item);
  return (
    <div className={`qv-card count-card ${d === null ? '' : 'done'}`}>
      <button type="button" className="qv-card-pic" onClick={() => say(name)} aria-label={`${t('voice.listen')}: ${name}`}>
        <span aria-hidden>{pictureOf(item)}</span><span className="qv-card-speaker" aria-hidden>🔊</span>
      </button>
      <div className="qv-card-main">
        <div className="qv-card-name">{name}</div>
        {other && <div className="qv-card-sub">{other}</div>}
      </div>
      <div className="count-row">
        <div className="count-sys"><span>{t('count.expected')}</span><b>{fmtQty(item.quantity)} {unit}</b></div>
        {d !== null && <b className={`count-diff ${d < 0 ? 'less' : d > 0 ? 'more' : 'same'}`}>{d === 0 ? '✓' : signed(d)}</b>}
        <label className="count-box">
          <input type="number" inputMode="decimal" min="0" step="any" placeholder="?" value={value ?? ''} onChange={(e) => onChange(e.target.value)} aria-label={`${t('count.counted')}: ${name}`} />
          <span>{unit}</span>
        </label>
      </div>
    </div>
  );
}

export default function StockCountPage() {
  const { t, lang } = useLang();
  const { user } = useAuth();
  const phone = useIsPhone();
  const say = useSpeaker(lang);
  const kitchen = user?.role === 'mess_staff';
  const cards = phone || kitchen; // managers on a computer keep the table
  const [cat, setCat] = useState('ALL');
  const toast = useToast();
  const [items, setItems] = useState([]);
  const [counts, setCounts] = useState({});
  const [reason, setReason] = useState('');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try { setItems((await messAPI.getItems()).data); } catch (e) { toast(errMsg(e), 'bad'); } finally { setLoading(false); }
  }, [toast]);
  useEffect(() => { load(); }, [load]);

  const changed = useMemo(() => items.filter((i) => counts[i._id] !== undefined && counts[i._id] !== '' && Number(counts[i._id]) !== i.quantity), [items, counts]);
  const cats = Object.keys(CATEGORY_EMOJI).filter((c) => items.some((i) => i.category === c));
  const shown = items.filter((i) => !cards || cat === 'ALL' || i.category === cat).filter((i) => i.name.toLowerCase().includes(q.toLowerCase()) || (i.nameTelugu || '').includes(q));

  const save = async () => {
    if (!changed.length) return toast(t('count.nothing'), 'bad');
    setSaving(true);
    let ok = 0;
    const saved = new Set();
    try {
      for (const i of changed) { await messAPI.countItem(i._id, { countedQty: Number(counts[i._id]), reason: reason.trim() || 'Physical count' }); ok++; saved.add(i._id); }
      toast(`${t('count.saved')} (${ok})`); say(t('count.saved')); setCounts({});
    } catch (e) {
      // Keep what was not saved yet (internet dropped half way), so nobody has to count again
      setCounts((c) => Object.fromEntries(Object.entries(c).filter(([id]) => !saved.has(id))));
      toast(`${errMsg(e)} (${ok}/${changed.length})`, 'bad');
    } finally { await load(); setSaving(false); }
  };

  if (cards) {
    return (
      <div className="page" style={{ maxWidth: 720 }}>
        <div className="page-header"><h1 className="page-title">{t('count.title')}</h1><p className="page-subtitle">{t('count.sub')}</p></div>
        <div className="qv-cats" role="tablist" aria-label={t('count.title')}>
          {['ALL', ...cats].map((c) => (
            <button key={c} type="button" role="tab" aria-selected={cat === c} className={`qv-cat ${cat === c ? 'on' : ''}`} onClick={() => setCat(c)}>
              <span aria-hidden>{c === 'ALL' ? '🧺' : CATEGORY_EMOJI[c]}</span>{t(`cat.${c}`)}
            </button>
          ))}
        </div>
        <input className="ui-input count-search" type="search" placeholder={t('common.search')} aria-label={t('common.search')} value={q} onChange={(e) => setQ(e.target.value)} />
        {loading ? <SkeletonRows n={6} /> : !shown.length ? <EmptyState icon="box" title={t('common.none')} /> : (
          <div className="qv-cards">
            {shown.map((i) => <CountCard key={i._id} item={i} say={say} value={counts[i._id]} onChange={(v) => setCounts((c) => ({ ...c, [i._id]: v }))} />)}
          </div>
        )}
        {changed.length > 0 && (
          <div className="count-save">
            {!kitchen && <input className="ui-input" placeholder={t('count.reason')} aria-label={t('count.reason')} value={reason} onChange={(e) => setReason(e.target.value)} />}
            <button type="button" className="qv-btn qv-btn-ok" onClick={save} disabled={saving}>
              {saving ? <span className="qv-spinner small" /> : <Icon name="check" size={34} stroke={3} />}<span>{t('count.save')} ({changed.length})</span>
            </button>
          </div>
        )}
      </div>
    );
  }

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
                const v = counts[i._id];
                const d = diffOf(v, i);
                return (
                  <tr key={i._id}>
                    <td><strong>{i.name}</strong>{i.nameTelugu && <div className="ui-row-sub">{i.nameTelugu}</div>}</td>
                    <td className="ui-num">{fmtQty(i.quantity)} {i.uom}</td>
                    <td><input type="number" inputMode="decimal" min="0" step="any" className="ui-input" value={v ?? ''} onChange={(e) => setCounts({ ...counts, [i._id]: e.target.value })} /></td>
                    <td className="ui-num" style={{ fontWeight: 700, color: d === null || d === 0 ? 'var(--text3)' : d < 0 ? 'var(--danger)' : 'var(--success)' }}>{d === null ? '—' : signed(d)}</td>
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
