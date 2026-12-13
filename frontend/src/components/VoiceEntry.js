import React, { useCallback, useEffect, useRef, useState } from 'react';
import { opsAPI, messAPI } from '../api';
import { useLang } from '../i18n';
import { Icon, useToast, errMsg, fmtQty } from './ui';

// Voice-first Quick Entry for kitchen staff who cannot read or write.
// Everything important is a picture, a big number, a sound or a spoken sentence: tap the mic, speak in Telugu,
// see the items as picture cards, hear them read back, tap the big green tick.

const MEALS = [
  { value: 'BREAKFAST', emoji: '🌅' }, { value: 'LUNCH', emoji: '☀️' }, { value: 'SNACKS', emoji: '☕' }, { value: 'DINNER', emoji: '🌙' }
];
const CATEGORY_EMOJI = { GROCERY: '🌾', VEGETABLE: '🥬', DAIRY: '🥛', MEAT: '🍗', SPICE: '🌶️', FRUIT: '🍌', OTHER: '📦' };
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

// Read text aloud in Telugu when the phone has a Telugu voice (most Android phones do). Never read Telugu with an English voice.
function useSpeaker(lang) {
  const [voice, setVoice] = useState(null);
  useEffect(() => {
    if (!window.speechSynthesis) return undefined;
    const pick = () => {
      const want = lang === 'te' ? 'te' : 'en';
      const vs = window.speechSynthesis.getVoices();
      setVoice(vs.find((v) => v.lang?.toLowerCase().startsWith(`${want}-in`)) || vs.find((v) => v.lang?.toLowerCase().startsWith(want)) || null);
    };
    pick();
    window.speechSynthesis.addEventListener?.('voiceschanged', pick);
    return () => window.speechSynthesis.removeEventListener?.('voiceschanged', pick);
  }, [lang]);
  return useCallback((text) => {
    if (!voice || !text) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice; u.lang = voice.lang; u.rate = 0.9;
    window.speechSynthesis.speak(u);
  }, [voice]);
}

const stepFor = (l) => (['Kg', 'Litre'].includes(l.uom) && l.qtyUsed < 5 ? 0.5 : 1);
const round = (n) => Math.round(n * 1000) / 1000;

export default function VoiceEntry({ meal, setMeal }) {
  const { t, lang } = useLang();
  const toast = useToast();
  const say = useSpeaker(lang);
  const [phase, setPhase] = useState('idle'); // idle | recording | thinking | review | saving | done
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
    if (data.mealType) setMeal(data.mealType);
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
  }, [readBack, say, setMeal, t, toast]);

  const stopTracks = () => { streamRef.current?.getTracks().forEach((tr) => tr.stop()); streamRef.current = null; };
  useEffect(() => () => { clearInterval(timerRef.current); stopTracks(); window.speechSynthesis?.cancel(); }, []);

  const sendAudio = async (blob) => {
    setPhase('thinking');
    try {
      const { data } = await opsAPI.voiceUsage(blob);
      merge(data);
    } catch (e) {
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
    rec.onerror = (e) => { if (e.error === 'not-allowed') micFailed('voice.noMic'); else if (e.error === 'audio-capture') micFailed('voice.micMissing'); };
    rec.onend = async () => {
      clearInterval(timerRef.current); beep(520);
      const text = said.join(', ').trim();
      if (!text) { setPhase(linesRef.current.length ? 'review' : 'idle'); say(t('voice.nothing')); return; }
      setPhase('thinking');
      try { const { data } = await opsAPI.parseUsage(text); merge({ ...data, transcript: text }); }
      catch (e) { toast(errMsg(e), 'bad'); setPhase(linesRef.current.length ? 'review' : 'idle'); }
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

  const reset = () => { setLines([]); setProblems([]); setHeard(''); setPhase('idle'); window.speechSynthesis?.cancel(); };
  const change = (i, delta) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, qtyUsed: Math.max(stepFor(l), round(l.qtyUsed + delta)) } : l)));
  const remove = (i) => setLines((ls) => { const n = ls.filter((_, j) => j !== i); if (!n.length) setPhase('idle'); return n; });
  const pickMeal = (m) => { setMeal(m); say(t(`meal.${m}`)); };

  const save = async () => {
    setPhase('saving');
    try {
      await messAPI.logConsumption({ mealType: meal, itemsUsed: lines.map((l) => ({ item: l.item, qtyUsed: l.qtyUsed })), particulars: 'Quick entry (voice)' });
      beep(660, 90); setTimeout(() => beep(990, 140), 110);
      say(t('voice.saved'));
      setPhase('done');
      setTimeout(reset, 2500);
    } catch (e) { toast(errMsg(e), 'bad'); say(t('voice.nothing')); setPhase('review'); }
  };

  const recording = phase === 'recording';
  const busy = phase === 'thinking' || phase === 'saving';
  const short = lines.some((l) => l.qtyUsed > l.available);

  if (phase === 'done') {
    return (
      <div className="qv-done" role="status">
        <div className="qv-done-circle"><Icon name="check" size={84} stroke={3} /></div>
        <div className="qv-done-text">{t('voice.saved')}</div>
      </div>
    );
  }

  return (
    <div className="qv">
      <div className="qv-meals" role="radiogroup" aria-label={t('quick.meal')}>
        {MEALS.map((m) => (
          <button key={m.value} type="button" role="radio" aria-checked={meal === m.value} className={`qv-meal ${meal === m.value ? 'on' : ''}`} onClick={() => pickMeal(m.value)}>
            <span className="qv-meal-emoji" aria-hidden>{m.emoji}</span><span>{t(`meal.${m.value}`)}</span>
          </button>
        ))}
      </div>

      {lines.length === 0 || recording || phase === 'thinking' ? (
        <div className="qv-stage">
          <button type="button" className={`qv-mic ${recording ? 'rec' : ''} ${phase === 'thinking' ? 'think' : ''}`} onClick={onMic} disabled={phase === 'thinking'}
            aria-label={recording ? t('voice.tapStop') : t('voice.tap')}>
            {phase === 'thinking' ? <span className="qv-spinner" /> : recording ? <span className="qv-stop" /> : <Icon name="mic" size={72} stroke={2} />}
          </button>
          <div className="qv-stage-label">{phase === 'thinking' ? t('voice.thinking') : recording ? `${t('voice.tapStop')} · 0:${String(seconds).padStart(2, '0')}` : t('voice.tap')}</div>
          {!recording && phase !== 'thinking' && <div className="qv-hint">{t('voice.hint')}</div>}
        </div>
      ) : null}

      {lines.length > 0 && !recording && phase !== 'thinking' && (
        <>
          <div className="qv-cards">
            {lines.map((l, i) => (
              <div key={String(l.item)} className={`qv-card ${l.qtyUsed > l.available ? 'short' : ''}`}>
                <button type="button" className="qv-card-pic" onClick={() => say(`${itemName(l)}, ${fmtQty(l.qtyUsed)} ${unitWord(l)}`)} aria-label={t('voice.listen')}>
                  <span aria-hidden>{CATEGORY_EMOJI[l.category] || '📦'}</span><span className="qv-card-speaker">🔊</span>
                </button>
                <div className="qv-card-main">
                  <div className="qv-card-name">{itemName(l)}</div>
                  {lang === 'te' && l.nameTelugu && <div className="qv-card-sub">{l.name}</div>}
                  {l.qtyUsed > l.available && <div className="qv-card-warn">⚠️ {t('voice.low')} ({fmtQty(l.available)})</div>}
                </div>
                <div className="qv-qty">
                  <button type="button" className="qv-step" onClick={() => change(i, -stepFor(l))} aria-label="−">−</button>
                  <div className="qv-qty-val"><span className="qv-qty-num">{fmtQty(l.qtyUsed)}</span><span className="qv-qty-unit">{unitWord(l)}</span></div>
                  <button type="button" className="qv-step" onClick={() => change(i, stepFor(l))} aria-label="+">+</button>
                </div>
                <button type="button" className="qv-remove" onClick={() => remove(i)} aria-label={t('common.cancel')}><Icon name="x" size={26} stroke={2.6} /></button>
              </div>
            ))}
          </div>

          <div className="qv-actions">
            <button type="button" className="qv-btn qv-btn-again" onClick={reset} disabled={busy} aria-label={t('voice.again')}>
              <Icon name="x" size={34} stroke={2.6} /><span>{t('voice.again')}</span>
            </button>
            <button type="button" className="qv-btn qv-btn-more" onClick={onMic} disabled={busy} aria-label={t('voice.more')}>
              <Icon name="mic" size={34} stroke={2.2} /><span>{t('voice.more')}</span>
            </button>
            <button type="button" className={`qv-btn qv-btn-ok ${short ? 'warn' : ''}`} onClick={save} disabled={busy || short} aria-label={t('voice.ok')}>
              {phase === 'saving' ? <span className="qv-spinner small" /> : <Icon name="check" size={40} stroke={3} />}<span>{t('voice.ok')}</span>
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
