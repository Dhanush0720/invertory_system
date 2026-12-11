import React, { useRef, useState } from 'react';
import { opsAPI, messAPI } from '../api';
import { useLang } from '../i18n';
import { Icon, Card, Segmented, Chip, useToast, errMsg, fmtQty } from '../components/ui';
import VoiceEntry from '../components/VoiceEntry';
import { useAuth } from '../context/AuthContext';

const guessMeal = () => { const h = new Date().getHours() + new Date().getMinutes() / 60; return h < 10.5 ? 'BREAKFAST' : h < 15.5 ? 'LUNCH' : h < 18.5 ? 'SNACKS' : 'DINNER'; };

export default function QuickEntryPage() {
  const { t, lang } = useLang();
  const toast = useToast();
  const [text, setText] = useState('');
  const [meal, setMeal] = useState(guessMeal());
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const recRef = useRef(null);
  const { user } = useAuth();
  // Kitchen staff (many cannot read or write) land on the voice screen; managers keep the typing screen.
  const [mode, setModeState] = useState(() => localStorage.getItem('quickMode') || (user?.role === 'mess_staff' ? 'voice' : 'type'));
  const setMode = (m) => { localStorage.setItem('quickMode', m); setModeState(m); };
  const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);

  const check = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try {
      const { data } = await opsAPI.parseUsage(text);
      setPreview(data);
      if (data.mealType) setMeal(data.mealType);
    } catch (e) { toast(errMsg(e), 'bad'); } finally { setBusy(false); }
  };
  const log = async () => {
    setBusy(true);
    try {
      await messAPI.logConsumption({ mealType: meal, itemsUsed: preview.lines.map((l) => ({ item: l.item, qtyUsed: l.qtyUsed })), particulars: 'Quick entry' });
      toast(t('quick.logged'));
      setText(''); setPreview(null);
    } catch (e) { toast(errMsg(e), 'bad'); } finally { setBusy(false); }
  };
  const speak = () => {
    if (!SR) return;
    if (listening) { recRef.current?.stop(); return; }
    const rec = new SR();
    rec.lang = lang === 'te' ? 'te-IN' : 'en-IN';
    rec.interimResults = false;
    rec.onresult = (e) => setText((x) => `${x}${x ? ', ' : ''}${e.results[0][0].transcript}`);
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recRef.current = rec; setListening(true); rec.start();
  };
  const ok = preview && preview.lines.length > 0 && preview.problems.length === 0;

  return (
    <div className="page" style={{ maxWidth: 720 }}>
      <div className="page-header" style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div><h1 className="page-title">{t('quick.title')}</h1>{mode === 'type' && <p className="page-subtitle">{t('quick.sub')}</p>}</div>
        <Segmented value={mode} onChange={setMode} options={[{ value: 'voice', icon: 'mic', label: t('voice.mode.voice') }, { value: 'type', icon: 'clipboard', label: t('voice.mode.type') }]} />
      </div>
      {mode === 'voice' ? <VoiceEntry meal={meal} setMeal={setMeal} /> : <>
      <Card>
        <div className="ui-field" style={{ marginTop: 8 }}>
          <label className="ui-label">{t('quick.meal')}</label>
          <Segmented value={meal} onChange={setMeal} options={['BREAKFAST', 'LUNCH', 'SNACKS', 'DINNER'].map((m) => ({ value: m, label: t(`meal.${m}`) }))} />
        </div>
        <div className="ui-field">
          <textarea className="ui-textarea" style={{ fontSize: 17, minHeight: 120 }} value={text} placeholder={t('quick.placeholder')} onChange={(e) => { setText(e.target.value); setPreview(null); }} />
          <div className="ui-row-sub" style={{ marginTop: 6 }}>{t('quick.example')} · kg, g, L, ml, కిలో, లీటర్</div>
        </div>
        <div className="ui-actions">
          <button className="ui-btn ui-btn-lg ui-btn-primary" onClick={check} disabled={busy || !text.trim()}>{t('quick.check')}</button>
          {SR && <button className={`ui-btn ui-btn-lg ${listening ? 'ui-btn-danger' : ''}`} onClick={speak}><Icon name="mic" size={17} />{listening ? t('quick.listening') : t('quick.mic')}</button>}
        </div>
      </Card>

      {preview && (
        <div style={{ marginTop: 16 }}>
          {preview.problems.length > 0 && (
            <div className="ui-banner bad"><Icon name="alert" size={18} /><div><strong>{t('quick.problems')}</strong><ul style={{ margin: '6px 0 0 18px' }}>{preview.problems.map((p) => <li key={p}>{p}</li>)}</ul></div></div>
          )}
          {preview.lines.length > 0 && (
            <Card pad={false}>
              <div style={{ padding: '4px 18px' }}>{preview.lines.map((l) => (
                <div className="ui-row" key={l.item}>
                  <div className="ui-row-main"><div className="ui-row-title">{l.name}</div><div className="ui-row-sub">{fmtQty(l.available)} {l.uom} in stock</div></div>
                  <Chip tone={l.qtyUsed > l.available ? 'bad' : 'info'}>{fmtQty(l.qtyUsed)} {l.uom}</Chip>
                </div>
              ))}</div>
              <div style={{ padding: 16 }}><button className="ui-btn ui-btn-lg ui-btn-primary" style={{ width: '100%' }} disabled={!ok || busy} onClick={log}><Icon name="check" size={17} />{t('quick.log')}</button></div>
            </Card>
          )}
        </div>
      )}
      </>}
    </div>
  );
}
