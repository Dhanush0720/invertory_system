import React, { useCallback, useEffect, useRef, useState } from 'react';
import { opsAPI, messAPI, ordersAPI, wakeServer } from '../api';
import { useLang } from '../i18n';
import { useAuth } from '../context/AuthContext';
import { useSpeaker } from '../hooks/useSpeaker';
import { Icon, useToast, errMsg, fmtQty, fmtTimeIST } from './ui';
import { isOffline, newId, queueAdd, queueRemove, queueRetry, useQueue } from '../utils/offlineQueue';
import { pictureOf } from '../utils/foodPictures';

// Voice-first Quick Entry for kitchen staff who cannot read or write.
// Everything important is a picture, a big number, a sound or a spoken sentence: tap the mic, speak in Telugu,
// see the items as picture cards, hear them read back, tap the big green tick.
// kind 'usage' logs what was cooked with; kind 'order' sends tomorrow's shopping list to the manager.
// Without internet, recordings and approved entries are kept on the phone (utils/offlineQueue) and sent later.

const MEALS = [
  { value: 'BREAKFAST', emoji: '🌅' }, { value: 'LUNCH', emoji: '☀️' }, { value: 'SNACKS', emoji: '☕' }, { value: 'DINNER', emoji: '🌙' }
];
const MAX_SECONDS = 60;

const pickMime = () => {
  if (typeof MediaRecorder === 'undefined') return null;
  return ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find((m) => MediaRecorder.isTypeSupported?.(m)) || '';
};

// Short beeps so staff know when the phone starts and stops listening, without reading anything.
function beep(freq = 880, ms = 120) {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx(); const o = ctx.createOscillator(); const g = ctx.createGain();
    o.frequency.value = freq; g.gain.value = 0.15; o.connect(g); g.connect(ctx.destination);
    o.start(); setTimeout(() => { o.stop(); ctx.close(); }, ms);
  } catch { /* no audio: fine */ }
}

const stepFor = (l) => (['Kg', 'Litre'].includes(l.uom) && l.qtyUsed < 5 ? 0.5 : 1);
const round = (n) => Math.round(n * 1000) / 1000;
// Orders run to 50-100 litres: whole steps, and fives above 10.
const orderStep = ({ uom, qtyUsed: q }, dir) => (q > 10 || (q === 10 && dir > 0) ? 5 : q < 1 || (q === 1 && dir < 0) ? stepFor({ uom, qtyUsed: q }) : 1);

export default function VoiceEntry({ meal, setMeal, kind = 'usage', items = [], lastLines = [], neededFor, onSaved }) {
  const isOrder = kind === 'order';
  const { user } = useAuth();
  const queue = useQueue(user?.id).filter((e) => e.kind === kind);
  const loadedRef = useRef(null);   // the saved recording now being checked on screen
  const entryIdRef = useRef(null);  // same id for every try of one entry, so the server counts it once
  const [recordedAt, setRecordedAt] = useState(null);
  const { t, lang } = useLang();
  const toast = useToast();
  const say = useSpeaker(lang);
  const [phase, setPhase] = useState('idle'); // idle | recording | thinking | review | saving | done | kept
  const [keptKey, setKeptKey] = useState('kept.saved');
  const [seconds, setSeconds] = useState(0);
  const [lines, setLines] = useState([]);
  const linesRef = useRef(lines); linesRef.current = lines;
  const [problems, setProblems] = useState([]);
  const [heard, setHeard] = useState('');
  const [serverVoice, setServerVoice] = useState(() => sessionStorage.getItem('voiceServerOff') !== '1');
  const recRef = useRef(null); const chunksRef = useRef([]); const timerRef = useRef(null); const streamRef = useRef(null);
  const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
  const canRecord = !!(navigator.mediaDevices?.getUserMedia && pickMime() !== null);

  const itemName = (l) => (lang === 'te' && l.nameTelugu) || l.name;
  const unitWord = (l) => t(`uom.${l.uom}`, l.uom);
  const readBack = useCallback((ls, probs) => {
    const parts = ls.map((l) => `${itemName(l)}, ${fmtQty(l.qtyUsed)} ${unitWord(l)}`);
    if (probs.length) parts.push(t('voice.sayAgain'));
    else if (ls.length) parts.push(t('voice.confirm'));
    say(parts.join('. '));
  }, [say, t, lang]);

  // Merge new results into what is already on screen ("say more" adds, same item adds up)
  const merge = useCallback((data) => {
    if (data.mealType && !isOrder) setMeal(data.mealType);
    if (data.transcript) setHeard((h) => (h ? `${h} · ${data.transcript}` : data.transcript));
    const next = linesRef.current.map((l) => ({ ...l }));
    for (const l of data.lines || []) {
      const same = next.find((x) => String(x.item) === String(l.item));
      if (same) same.qtyUsed = round(same.qtyUsed + l.qtyUsed); else next.push(l);
    }
    setLines(next);
    setProblems(data.problems || []);
    if (!next.length && !(data.problems || []).length) { say(t('voice.nothing')); toast(t('voice.nothing'), 'bad'); setPhase('idle'); return; }
    readBack(data.lines || [], data.problems || []);
    setPhase(next.length ? 'review' : 'idle');
  }, [readBack, say, setMeal, t, toast, isOrder]);

  useEffect(() => { wakeServer(); }, []);

  // No internet, or no answer in time: put it on the phone, say which it was, then carry on.
  const keep = async (entry) => {
    await queueAdd({ id: newId(), kind, userId: user.id, meal, ...entry });
    const key = navigator.onLine === false ? 'kept.saved' : 'kept.slow';
    setKeptKey(key); say(t(key));
    setPhase('kept');
  };

  // A recording made offline has now been understood: bring it up for the usual check as soon as the screen is free.
  const ready = queue.find((e) => e.result && !e.error);
  useEffect(() => {
    if (!ready || phase !== 'idle' || linesRef.current.length || loadedRef.current) return;
    if (!isOrder && ready.meal) setMeal(ready.meal);
    const found = (ready.result.lines || []).length > 0;
    if (found) { loadedRef.current = ready.id; setRecordedAt(ready.createdAt); }
    else queueRemove(ready.id).catch(() => {}); // nothing usable in it; merge() asks to say it again
    merge(ready.result);
  }, [ready, phase, isOrder, merge, setMeal]);

  const stopTracks = () => { streamRef.current?.getTracks().forEach((tr) => tr.stop()); streamRef.current = null; };
  useEffect(() => () => { clearInterval(timerRef.current); stopTracks(); window.speechSynthesis?.cancel(); }, []);

  const sendAudio = async (blob) => {
    setPhase('thinking');
    try {
      const { data } = await opsAPI.voiceUsage(blob, kind);
      merge(data);
    } catch (e) {
      if (isOffline(e) || e.response?.status === 504) {
        try { await keep({ stage: 'voice', blob }); return; } catch (err) { console.error('could not keep recording:', err); }
      }
      if (e.response?.status === 503 && SR) { // server has no Gemini key: use the phone's own speech recognition from now on
        sessionStorage.setItem('voiceServerOff', '1'); setServerVoice(false); toast(t('voice.fallback'), 'bad');
      } else { toast(errMsg(e), 'bad'); say(t('voice.nothing')); }
      setPhase(linesRef.current.length ? 'review' : 'idle');
    }
  };

  // Shown and spoken: kitchen staff may not be able to read it
  const micFailed = (key) => { toast(t(key), 'bad'); say(t(key)); };

  const startServerRecording = async () => {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } }); }
    catch (e) { micFailed(e.name === 'NotAllowedError' ? 'voice.noMic' : 'voice.micMissing'); return; }
    streamRef.current = stream;
    const mime = pickMime();
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : undefined);
    chunksRef.current = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunksRef.current.push(e.data); };
    rec.onstop = () => {
      clearInterval(timerRef.current); stopTracks(); beep(520);
      const blob = new Blob(chunksRef.current, { type: rec.mimeType || mime || 'audio/webm' });
      if (blob.size < 1500) { setPhase(linesRef.current.length ? 'review' : 'idle'); say(t('voice.nothing')); return; } // tapped by mistake
      sendAudio(blob);
    };
    recRef.current = rec;
    window.speechSynthesis?.cancel();
    beep(880);
    rec.start(250);
    setSeconds(0); setPhase('recording');
    timerRef.current = setInterval(() => setSeconds((s) => { if (s + 1 >= MAX_SECONDS) rec.state === 'recording' && rec.stop(); return s + 1; }), 1000);
  };

  // Fallback when the server cannot understand audio: browser speech recognition in Telugu, then the text parser.
  const startPhoneRecognition = () => {
    const rec = new SR();
    rec.lang = lang === 'te' ? 'te-IN' : 'en-IN';
    rec.interimResults = false; rec.continuous = true; rec.maxAlternatives = 1;
    const said = [];
    rec.onresult = (e) => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) said.push(e.results[i][0].transcript); };
    rec.onerror = (e) => { if (e.error === 'not-allowed') micFailed('voice.noMic'); else if (e.error === 'audio-capture') micFailed('voice.micMissing'); else if (e.error === 'network') { sessionStorage.removeItem('voiceServerOff'); setServerVoice(true); micFailed(navigator.onLine === false ? 'kept.needNet' : 'voice.off'); } };
    rec.onend = async () => {
      clearInterval(timerRef.current); beep(520);
      const text = said.join(', ').trim();
      if (!text) { setPhase(linesRef.current.length ? 'review' : 'idle'); say(t('voice.nothing')); return; }
      setPhase('thinking');
      try { const { data } = await opsAPI.parseUsage(text, kind); merge({ ...data, transcript: text }); }
      catch (e) {
        if (isOffline(e)) { try { await keep({ stage: 'voice', text }); return; } catch { /* storage blocked: fall through to the message */ } }
        toast(errMsg(e), 'bad'); setPhase(linesRef.current.length ? 'review' : 'idle'); }
    };
    recRef.current = rec;
    window.speechSynthesis?.cancel();
    beep(880); rec.start();
    setSeconds(0); setPhase('recording');
    timerRef.current = setInterval(() => setSeconds((s) => { if (s + 1 >= MAX_SECONDS) rec.stop(); return s + 1; }), 1000);
  };

  const onMic = () => {
    if (phase === 'recording') { recRef.current?.stop(); return; }
    if (phase === 'thinking' || phase === 'saving') return;
    if (serverVoice && canRecord) startServerRecording();
    else if (SR) startPhoneRecognition();
    else toast(t('voice.noMic'), 'bad');
  };

  const reset = () => {
    if (loadedRef.current) queueRemove(loadedRef.current).catch(() => {});
    loadedRef.current = null; entryIdRef.current = null;
    setRecordedAt(null); setLines([]); setProblems([]); setHeard(''); setPhase('idle'); window.speechSynthesis?.cancel();
  };
  const addItem = (it) => {
    const line = { item: it._id, name: it.name, nameTelugu: it.nameTelugu, category: it.category, uom: it.uom, available: it.quantity };
    const cur = linesRef.current.find((l) => l.item === it._id);
    if (cur) change(linesRef.current.indexOf(cur), 1);
    else setLines((ls) => [...ls, { ...line, qtyUsed: 1 }]);
    say(itemName(line)); setPhase('review');
  };
  const fillFromLast = () => { setLines(lastLines); setPhase('review'); readBack(lastLines, []); };
  const change = (i, dir) => setLines((ls) => ls.map((l, j) => {
    if (j !== i) return l;
    const step = isOrder ? orderStep(l, dir) : stepFor(l);
    return { ...l, qtyUsed: Math.max(Math.min(step, stepFor(l)), round((Number(l.qtyUsed) || 0) + dir * step)) };
  }));
  const setQty = (i, v) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, qtyUsed: v === '' ? '' : Math.max(0, Number(v)) } : l)));
  const remove = (i) => setLines((ls) => { const n = ls.filter((_, j) => j !== i); if (!n.length) setTimeout(reset); return n; });
  const pickMeal = (m) => { setMeal(m); say(t(`meal.${m}`)); };

  const save = async () => {
    setPhase('saving');
    entryIdRef.current = entryIdRef.current || newId();
    const payload = isOrder
      ? { clientId: entryIdRef.current, neededFor, lines: lines.map((l) => ({ item: l.item, qty: l.qtyUsed })) }
      : { clientId: entryIdRef.current, mealType: meal, date: recordedAt || undefined, itemsUsed: lines.map((l) => ({ item: l.item, qtyUsed: l.qtyUsed })), particulars: 'Quick entry (voice)' };
    try {
      if (isOrder) await ordersAPI.request(payload); else await messAPI.logConsumption(payload);
      beep(660, 90); setTimeout(() => beep(990, 140), 110);
      say(t(isOrder ? 'req.sent' : 'voice.saved'));
      setPhase('done');
      setTimeout(reset, 2500);
      onSaved?.();
    } catch (e) {
      if (isOffline(e)) {
        try {
          await keep({ id: entryIdRef.current, stage: 'confirmed', payload: isOrder ? payload : { ...payload, date: recordedAt || new Date().toISOString() } });
          if (loadedRef.current) await queueRemove(loadedRef.current);
          loadedRef.current = null; entryIdRef.current = null;
          setRecordedAt(null); setLines([]); setProblems([]); setHeard('');
          return;
        } catch (err) { console.error('could not keep entry:', err); }
      }
      toast(errMsg(e), 'bad'); setPhase('review');
    }
  };

  const recording = phase === 'recording';
  const busy = phase === 'thinking' || phase === 'saving';
  const isShort = (l) => !isOrder && l.qtyUsed > l.available;
  const short = lines.some((l) => isShort(l) || !(l.qtyUsed > 0));
  const waiting = queue.filter((e) => !e.error && !e.result).length;
  const failed = queue.filter((e) => e.error);

  // After 'kept' go back to what was on screen (or a fresh start)
  useEffect(() => {
    if (phase !== 'kept') return undefined;
    const id = setTimeout(() => setPhase(linesRef.current.length ? 'review' : 'idle'), 3500);
    return () => clearTimeout(id);
  }, [phase]);

  if (phase === 'kept') {
    return (
      <div className="qv-done qv-kept" role="status">
        <div className="qv-done-circle"><Icon name="download" size={44} stroke={2} /></div>
        <div className="qv-done-text">{t(keptKey)}</div>
      </div>
    );
  }
  if (phase === 'done') {
    return (
      <div className="qv-done" role="status">
        <div className="qv-done-circle"><Icon name="check" size={44} stroke={3} /></div>
        <div className="qv-done-text">{t(isOrder ? 'req.sent' : 'voice.saved')}</div>
      </div>
    );
  }

  return (
    <div className="qv">
      {waiting > 0 && (
        <button type="button" className="qv-waiting" onClick={() => say(t('kept.saved'))}>
          <Icon name="wifi" size={26} /><b>{waiting}</b><span>{t('kept.waiting')}</span>
        </button>
      )}
      {failed.map((e) => (
        <div key={e.id} className="qv-waiting bad" role="alert">
          <Icon name="alert" size={26} /><span><b>{t('kept.failed')}</b> · {fmtTimeIST(e.createdAt)}<br />{e.error}</span>
          <button type="button" className="ui-btn" onClick={() => queueRetry(e.id, user.id)}><Icon name="refresh" size={18} />{t('kept.retry')}</button>
          <button type="button" className="qv-remove" onClick={() => queueRemove(e.id)} aria-label={t('common.cancel')}><Icon name="x" size={22} stroke={2.6} /></button>
        </div>
      ))}
      {isOrder && !recording && phase !== 'thinking' && (
        <>
          {lastLines.length > 0 && !lines.length && <button type="button" className="qv-same" onClick={fillFromLast}><Icon name="refresh" size={30} />{t('req.same')}</button>}
          <div className="qv-tiles">
            {items.map((it) => {
              const on = lines.find((l) => l.item === it._id);
              return (
                <button key={it._id} type="button" className={`qv-tile ${on ? 'on' : ''}`} onClick={() => addItem(it)} disabled={busy}>
                  <span className="qv-tile-pic" aria-hidden>{pictureOf(it)}</span><span>{itemName(it)}</span>
                  {on && <b className="qv-tile-qty">{fmtQty(on.qtyUsed)}</b>}
                </button>
              );
            })}
          </div>
        </>
      )}
      {recordedAt && lines.length > 0 && <div className="qv-waiting ok"><Icon name="clock" size={22} /><span>{t('kept.recorded')} <b>{fmtTimeIST(recordedAt)}</b></span></div>}
      {!isOrder && <div className="qv-meals" role="radiogroup" aria-label={t('quick.meal')}>
        {MEALS.map((m) => (
          <button key={m.value} type="button" role="radio" aria-checked={meal === m.value} className={`qv-meal ${meal === m.value ? 'on' : ''}`} onClick={() => pickMeal(m.value)}>
            <span className="qv-meal-emoji" aria-hidden>{m.emoji}</span><span>{t(`meal.${m.value}`)}</span>
          </button>
        ))}
      </div>}

      {lines.length === 0 || recording || phase === 'thinking' ? (
        <div className="qv-stage">
          <button type="button" className={`qv-mic ${recording ? 'rec' : ''} ${phase === 'thinking' ? 'think' : ''}`} onClick={onMic} disabled={phase === 'thinking'}
            aria-label={recording ? t('voice.tapStop') : t('voice.tap')}>
            {phase === 'thinking' ? <span className="qv-spinner" /> : recording ? <span className="qv-stop" /> : <Icon name="mic" size={34} stroke={1.9} />}
          </button>
          <div className="qv-stage-label">{phase === 'thinking' ? t('voice.thinking') : recording ? `${t('voice.tapStop')} · 0:${String(seconds).padStart(2, '0')}` : t('voice.tap')}</div>
          {!recording && phase !== 'thinking' && <div className="qv-hint">{t(isOrder ? 'req.hint' : 'voice.hint')}</div>}
        </div>
      ) : null}

      {lines.length > 0 && !recording && phase !== 'thinking' && (
        <>
          <div className="qv-cards">
            {lines.map((l, i) => (
              <div key={String(l.item)} className={`qv-card ${isShort(l) ? 'short' : ''}`}>
                <button type="button" className="qv-card-pic" onClick={() => say(`${itemName(l)}, ${fmtQty(l.qtyUsed)} ${unitWord(l)}`)} aria-label={t('voice.listen')}>
                  <span aria-hidden>{pictureOf(l)}</span><span className="qv-card-speaker">🔊</span>
                </button>
                <div className="qv-card-main">
                  <div className="qv-card-name">{itemName(l)}</div>
                  {lang === 'te' && l.nameTelugu && <div className="qv-card-sub">{l.name}</div>}
                  {isShort(l) && <div className="qv-card-warn">⚠️ {t('voice.low')} ({fmtQty(l.available)})</div>}
                </div>
                <div className="qv-qty">
                  <button type="button" className="qv-step" onClick={() => change(i, -1)} aria-label="−">−</button>
                  <div className="qv-qty-val">{isOrder
                    ? <input className="qv-qty-num" type="number" inputMode="decimal" min="0" step="any" value={l.qtyUsed} onChange={(e) => setQty(i, e.target.value)} aria-label={itemName(l)} />
                    : <span className="qv-qty-num">{fmtQty(l.qtyUsed)}</span>}<span className="qv-qty-unit">{unitWord(l)}</span></div>
                  <button type="button" className="qv-step" onClick={() => change(i, 1)} aria-label="+">+</button>
                </div>
                <button type="button" className="qv-remove" onClick={() => remove(i)} aria-label={t('common.cancel')}><Icon name="x" size={26} stroke={2.6} /></button>
              </div>
            ))}
          </div>

          <div className="qv-actions">
            <button type="button" className="qv-act" onClick={reset} disabled={busy} aria-label={t('voice.again')} title={t('voice.again')}><Icon name="trash" size={22} /></button>
            <button type="button" className="qv-act" onClick={onMic} disabled={busy} aria-label={t('voice.more')} title={t('voice.more')}><Icon name="mic" size={22} /></button>
            <button type="button" className="qv-act qv-act-ok" onClick={save} disabled={busy || short}>
              {phase === 'saving' ? <span className="qv-spinner small" /> : <Icon name={isOrder ? 'send' : 'check'} size={20} stroke={2.2} />}{t(isOrder ? 'req.send' : 'voice.ok')}
            </button>
          </div>
        </>
      )}

      {problems.length > 0 && !recording && phase !== 'thinking' && (
        <div className="qv-problems" onClick={() => say(t('voice.sayAgain'))}>
          <div className="qv-problems-title">❓ {t('voice.unclear')}</div>
          <ul>{problems.map((p) => <li key={p}>{p}</li>)}</ul>
        </div>
      )}

      {heard && <div className="qv-heard"><span>{t('voice.heard')}:</span> {heard}</div>}
    </div>
  );
}
