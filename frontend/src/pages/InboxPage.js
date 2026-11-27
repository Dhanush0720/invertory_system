import React, { useCallback, useEffect, useState } from 'react';
import { opsAPI } from '../api';
import { useLang } from '../i18n';
import { Icon, Chip, Card, EmptyState, SkeletonRows, useToast, errMsg, timeAgo } from '../components/ui';

export default function InboxPage() {
  const { t } = useLang();
  const toast = useToast();
  const [items, setItems] = useState([]);
  const [all, setAll] = useState(false);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    try { setItems((await opsAPI.inbox(all)).data); } catch (e) { toast(errMsg(e), 'bad'); } finally { setLoading(false); }
  }, [all, toast]);
  useEffect(() => { load(); }, [load]);
  const done = async (id) => { try { await opsAPI.markHandled(id); load(); } catch (e) { toast(errMsg(e), 'bad'); } };
  const doneAll = async () => { try { await opsAPI.markAllHandled(); load(); } catch (e) { toast(errMsg(e), 'bad'); } };

  return (
    <div className="page">
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div><h1 className="page-title">{t('inbox.title')}</h1><p className="page-subtitle">{t('inbox.sub')}</p></div>
        <div className="ui-actions">
          <button className="ui-btn" onClick={() => setAll(!all)}>{all ? t('inbox.title') : t('inbox.handled')}</button>
          {!all && items.length > 0 && <button className="ui-btn ui-btn-primary" onClick={doneAll}><Icon name="check" size={15} />{t('inbox.markAll')}</button>}
        </div>
      </div>
      {loading ? <SkeletonRows /> : (
        <Card pad={false}>
          {!items.length ? <EmptyState icon="inbox" title={t('inbox.empty')} /> : (
            <div style={{ padding: '4px 18px' }}>{items.map((m) => (
              <div className="ui-row" key={m._id} style={{ alignItems: 'flex-start', opacity: m.handled ? 0.55 : 1 }}>
                <div className="ui-avatar"><Icon name={m.kind === 'voice' ? 'mic' : m.kind === 'system' ? 'bolt' : 'inbox'} size={15} /></div>
                <div className="ui-row-main">
                  <div className="ui-row-title">{m.fromName || m.fromPhone || 'System'} {m.urgent && <Chip tone="bad">{t('inbox.urgent')}</Chip>} {m.afterHours && <Chip tone="muted">{t('inbox.afterHours')}</Chip>}</div>
                  <div style={{ fontSize: 13.5, marginTop: 4, whiteSpace: 'pre-wrap', color: 'var(--text2)' }}>{m.body}</div>
                  <div className="ui-row-sub">{timeAgo(m.createdAt)}</div>
                </div>
                {!m.handled && <button className="ui-btn ui-btn-sm" onClick={() => done(m._id)}><Icon name="check" size={14} />{t('inbox.handled')}</button>}
              </div>
            ))}</div>
          )}
        </Card>
      )}
    </div>
  );
}
